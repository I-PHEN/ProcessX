/**
 * Feedback's rules, with no browser or server code: which labs there are, when the small question
 * may be asked, and what may be sent. The app, the API and scripts/validate-feedback.ts share them.
 */
import { z } from 'zod';
import { DEVICES } from './device';

export { deviceOf, DEVICES, type Device } from './device';

/** Every place feedback and visits are counted by, in the order the owner page lists them. */
export const LAB_NAMES = {
  plant: 'The plant',
  power: 'Power station',
  pump: 'Pump',
  'heat-exchanger': 'Heat exchanger',
  cstr: 'Reactor',
  distillation: 'Column',
  'flash-drum': 'Flash drum',
  decanter: 'Decanter',
  boiler: 'Boiler',
  compressor: 'Compressor',
  turbine: 'Steam turbine',
  generator: 'Generator',
  'cooling-tower': 'Cooling tower',
} as const;
export type LabId = keyof typeof LAB_NAMES;
export const LAB_IDS = Object.keys(LAB_NAMES) as LabId[];
export const isLabId = (s: unknown): s is LabId => typeof s === 'string' && Object.hasOwn(LAB_NAMES, s);

/** What they had just finished. */
export const AFTER = ['story', 'fix'] as const;
export type After = (typeof AFTER)[number];

// ── When to ask ─────────────────────────────────────────────────────────────────────────────────

export const ASKS_PER_DAY = 2;
/** A breath after the last screen, so the question does not jump in. */
export const ASK_AFTER_MS = 2_500;
/** Nobody touched it: it goes away by itself. */
export const ASK_GONE_MS = 20_000;
/** Something else is on the screen (a sign-in offer, an answer from Gibbs): wait this long, then let it go. */
export const ASK_WAIT_MS = 60_000;

export interface AskLog {
  /** The student's own day the count is for. */
  day: string;
  count: number;
}

export function parseAskLog(raw: string | null): AskLog {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<AskLog> | null;
    if (v && typeof v.day === 'string' && Number.isInteger(v.count) && v.count! >= 0) return { day: v.day, count: v.count! };
  } catch {
    // broken storage counts as nothing asked
  }
  return { day: '', count: 0 };
}

/** Once per lab, ever, and at most twice a day. */
export function mayAsk(o: { today: string; log: AskLog; labAsked: boolean }): boolean {
  return !o.labAsked && (o.log.day !== o.today || o.log.count < ASKS_PER_DAY);
}

export const afterAsking = (log: AskLog, today: string): AskLog => ({ day: today, count: log.day === today ? log.count + 1 : 1 });

/** How "asked in this lab" is kept: with the tours already seen, so it follows a signed-in student. */
export const askedKey = (lab: LabId) => `asked-${lab}`;

export type AskStep =
  /** A story, a prediction, a case or Prove has the screen: this moment has passed. */
  | 'drop'
  | 'wait'
  | 'show';

export function nextAskStep(o: { busy: boolean; covered: boolean; waitedMs: number }): AskStep {
  if (o.busy || (o.covered && o.waitedMs >= ASK_WAIT_MS)) return 'drop';
  return o.covered ? 'wait' : 'show';
}

// ── What may be sent ────────────────────────────────────────────────────────────────────────────

export const MESSAGE_MAX = 2_000;
export const LINE_MAX = 500;
export const CONTACT_MAX = 120;

/** Trimmed, capped, and without control characters (a NUL would make Postgres refuse the row). */
const words = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim());

const id = z.string().uuid();

/** The small question: sent once with the answer, and again with the same id if they add a line. */
export const MomentSchema = z.object({
  kind: z.literal('moment'),
  id,
  vid: id,
  lab: z.enum(LAB_IDS as [LabId, ...LabId[]]),
  after: z.enum(AFTER),
  /** Which case, when it was one. */
  item: words(60).optional(),
  answer: z.enum(['yes', 'no']),
  device: z.enum(DEVICES),
  message: words(LINE_MAX).optional(),
});
export type MomentAnswer = z.infer<typeof MomentSchema>;

/** The "Send feedback" form. Only the message is needed. */
export const FormSchema = z.object({
  kind: z.literal('form'),
  id,
  vid: id,
  message: words(MESSAGE_MAX).pipe(z.string().min(1)),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  contact: words(CONTACT_MAX).optional(),
  /** The tag the button was on: "P-100", "Cover", "HOME". */
  unit: words(40),
  page: words(200),
  device: z.enum(DEVICES),
  /** Honeypot: people never see or fill this field. */
  website: z.string().max(200).optional(),
});
export type FormFeedback = z.infer<typeof FormSchema>;

export const FeedbackSchema = z.discriminatedUnion('kind', [MomentSchema, FormSchema]);

/** "/lab/pump" → "pump": the lab a form was sent from, if it was one. */
export function labOfPage(page: string): LabId | null {
  const plant = /^\/(plant|power)\/?$/.exec(page)?.[1];
  if (isLabId(plant)) return plant;
  const slug = /^\/lab\/([a-z-]+)\/?$/.exec(page)?.[1];
  if (isLabId(slug)) return slug;
  return /^\/lab\/?$/.test(page) ? 'distillation' : null;
}
