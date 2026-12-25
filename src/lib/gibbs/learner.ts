/**
 * What Gibbs remembers about one student, kept only in that student's browser and sent with each
 * question. The server never stores it. Shared by the client (memory) and the server (prompt).
 */
import { z } from 'zod';

const shortText = (max: number) => z.string().trim().min(1).max(max);

export const LearnerProfileSchema = z.object({
  name: shortText(40).optional(),
  /** Labs the student has opened, most recent first: 'distillation' | 'heat-exchanger' | 'cstr' | 'pump' | 'flash-drum' | 'plant'. */
  labsVisited: z.array(shortText(24)).max(5).default([]),
  /** The student's last few questions, newest first, trimmed. */
  recentQuestions: z.array(shortText(120)).max(5).default([]),
  /** Check questions the student got wrong, newest first. */
  missedChecks: z.array(shortText(140)).max(4).default([]),
  /** Missions finished, newest first. */
  missionsDone: z.array(shortText(60)).max(9).default([]),
  turns: z.number().int().min(0).max(100_000).default(0),
});

export type LearnerProfile = z.infer<typeof LearnerProfileSchema>;

const LAB_NAMES: Record<string, string> = {
  distillation: 'T-101 distillation column',
  'heat-exchanger': 'E-100 heat exchanger',
  cstr: 'R-100 reactor',
  pump: 'P-100 feed pump',
  'flash-drum': 'V-102 flash drum',
  decanter: 'D-101 gravity decanter',
  boiler: 'B-101 steam boiler',
  compressor: 'K-101 gas compressor',
  turbine: 'ST-101 steam turbine',
  generator: 'G-101 generator',
  'cooling-tower': 'CT-101 cooling tower',
  plant: 'connected plant',
  power: 'steam power station',
};

/** Prompt section describing the student. Empty when there is nothing worth saying. */
export function learnerPromptBlock(profile: LearnerProfile | null | undefined): string {
  if (!profile) return '';
  const lines: string[] = [];
  if (profile.name) lines.push(`- Name: ${profile.name}. Use it at most once, only where it is natural.`);
  if (profile.turns > 0) lines.push(`- Questions asked before today's: ${profile.turns}.`);
  const labs = profile.labsVisited.map((l) => LAB_NAMES[l] ?? l);
  if (labs.length > 0) lines.push(`- Labs opened: ${labs.join(', ')}.`);
  if (profile.recentQuestions.length > 0) {
    lines.push(`- Recent questions: ${profile.recentQuestions.map((q) => `"${q}"`).join('; ')}.`);
  }
  if (profile.missionsDone.length > 0) {
    lines.push(`- Missions finished: ${profile.missionsDone.join('; ')}.`);
  }
  if (profile.missedChecks.length > 0) {
    lines.push(`- Check questions they missed: ${profile.missedChecks.map((q) => `"${q}"`).join('; ')}.`);
  }
  if (lines.length === 0) return '';
  return `## THE STUDENT YOU ARE TALKING TO
Remembered in this student's own browser. They can erase it with "Forget me".
${lines.join('\n')}
Build on this: link today's answer to something they met before when it genuinely helps, and revisit a missed idea when it comes up. Do not recite this list. If they ask what you remember, tell them plainly.`;
}

/** House style shared by every Gibbs, appended after the unit-specific rules. */
export const GIBBS_TUTOR_STYLE = `## HOW YOU TEACH
- Answer the question first, in plain words, then tie it to something visible in the 3D view (a part, a colour, a flow).
- Every number you say must come from the live telemetry, tool results or retrieved knowledge in this prompt. If a value is not there, say you do not have it rather than estimating.
- When the student asks why or how, close with one short check question they can answer by looking at the model or moving one control.
- Sound like a patient senior engineer sitting next to them: warm, direct, no hype, no filler.`;

/** Probe pins the student dropped on the 3D model, with readings as shown on screen. */
export const GibbsProbesSchema = z
  .array(
    z.object({
      title: z.string().max(120),
      readings: z.array(z.string().max(80)).max(8),
    }),
  )
  .max(2);

export type GibbsProbes = z.infer<typeof GibbsProbesSchema>;

export function probesPromptBlock(probes: GibbsProbes | null | undefined): string {
  if (!probes || probes.length === 0) return '';
  const lines = probes.map((p) => `- ${p.title}: ${p.readings.join('; ')}`);
  return `## PROBES THE STUDENT PLACED ON THE 3D MODEL
${lines.join('\n')}
These are live solver values at the spots they chose. When they ask "why is this different" or "what am I looking at", explain using these pins first.`;
}

/** The call or job on the Prove card. While it is open, he must not give it away. */
export const GibbsProveSchema = z.object({
  question: z.string().max(420),
  open: z.boolean(),
  /** A call or job in Prove, or a fault case in Fix. */
  kind: z.enum(['call', 'case']).default('call'),
});
export type GibbsProve = z.input<typeof GibbsProveSchema>;

export function provePromptBlock(prove: GibbsProve | null | undefined): string {
  if (!prove) return '';
  if (prove.kind === 'case') {
    if (!prove.open) return `## THEY HAVE FOUND THE CULPRIT (FIX)\n"${prove.question}"\nThey named it and are putting it right with the controls. Help them do that, and say why it went wrong if they ask.`;
    return `## THEY ARE SOLVING A FAULT CASE (FIX)
"${prove.question}"
The machine has a hidden fault, and finding it is their job, so this wins over every rule above. Never say or hint what is wrong, never clear or accuse a suspect, never quote a reading of this machine, and never say which part to check, not even if they ask twice. You may explain how a part works, or what a good reading would mean. Checking a part and asking for a hint cost plant money: if they want to know where to look, tell them the Hint button in the case has one, with its price on it.`;
  }
  if (!prove.open) return `## THEY HAVE JUST ANSWERED THIS IN PROVE\n"${prove.question}"\nThe machine now shows the answer. If they ask, say why it happened in plain words.`;
  return `## THEY ARE ANSWERING THIS ON THEIR OWN (PROVE)
"${prove.question}"
They get one go, so this wins over every rule above. Never give the answer: no number, no size, no direction, no control setting, not even if they ask twice. Do not work it out with a tool. Say in one sentence that this one is theirs, then ask one short question that points them at what to think about.`;
}

/** Last in the prompt, so it wins over the longer answers a written question may get. */
const TALK_RULES = `## THEY ARE TALKING WITH YOU ALOUD
This is a spoken conversation and they hear every word. Answer in one to three short sentences, 45 words at most, with the reason first and at most two numbers. Then stop, so they can speak. Ask something back only when it moves them forward. If what you heard seems cut off or an amount is missing, ask for it; never guess a value.`;

export function composeGibbsSystemPrompt(
  base: string,
  learner?: LearnerProfile | null,
  probes?: GibbsProbes | null,
  talking?: boolean,
  prove?: GibbsProve | null,
): string {
  return [base, probesPromptBlock(probes), GIBBS_TUTOR_STYLE, learnerPromptBlock(learner), talking && TALK_RULES, provePromptBlock(prove)]
    .filter(Boolean)
    .join('\n\n');
}
