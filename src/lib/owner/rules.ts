/**
 * The owner's page and weekly email, as plain rules: who is an owner, which days a week covers, and
 * the words for the numbers. No database, no browser. Checked by scripts/validate-feedback.ts.
 */
import { addDays, weekLabel, weekOf } from '@/lib/week/rules';

// ── Who ─────────────────────────────────────────────────────────────────────────────────────────

/** The OWNER_EMAILS setting: comma separated, any case. Missing or empty means nobody. */
export function parseOwnerEmails(raw: string | null | undefined): string[] {
  const all = (raw ?? '').split(',').map((s) => s.trim().toLowerCase());
  return [...new Set(all.filter((s) => /^[^\s@,<>"]+@[^\s@,<>"]+$/.test(s)))];
}

/** Only an address the person has proved is theirs, and that the setting names. */
export function isOwner(user: { email?: string | null; emailVerified?: boolean | null } | null | undefined, owners: readonly string[]): boolean {
  if (!user?.email || user.emailVerified !== true) return false;
  return owners.includes(user.email.trim().toLowerCase());
}

// ── When ────────────────────────────────────────────────────────────────────────────────────────

/** Whole UTC days, `to` not included. */
export interface Span {
  from: string;
  to: string;
}

export const RANGES = ['week', 'month', 'all'] as const;
export type Range = (typeof RANGES)[number];
export const isRange = (s: unknown): s is Range => RANGES.includes(s as Range);

export function spans(today: string): Record<'today' | Range, Span> {
  const to = addDays(today, 1);
  return { today: { from: today, to }, week: { from: weekOf(today), to }, month: { from: `${today.slice(0, 7)}-01`, to }, all: { from: '2020-01-01', to } };
}

/** The week that has just ended, and the one before it. */
export function lastTwoWeeks(today: string): { last: Span; before: Span } {
  const monday = weekOf(today);
  return { last: { from: addDays(monday, -7), to: monday }, before: { from: addDays(monday, -14), to: addDays(monday, -7) } };
}

// ── The sums ────────────────────────────────────────────────────────────────────────────────────

export interface Totals {
  people: number;
  /** Of those people, the ones who had been here on an earlier day. */
  cameBack: number;
  signUps: number;
  labsOpened: number;
  storiesStarted: number;
  storiesFinished: number;
  fixSolved: number;
  proveAnswered: number;
  gibbsQuestions: number;
  madeSense: number;
  notReally: number;
}
export const NO_TOTALS: Totals = {
  people: 0,
  cameBack: 0,
  signUps: 0,
  labsOpened: 0,
  storiesStarted: 0,
  storiesFinished: 0,
  fixSolved: 0,
  proveAnswered: 0,
  gibbsQuestions: 0,
  madeSense: 0,
  notReally: 0,
};

const WEEK_ROWS: ReadonlyArray<[keyof Totals, string]> = [
  ['people', 'People'],
  ['cameBack', 'Had been here before'],
  ['signUps', 'Signed up'],
  ['labsOpened', 'Labs opened'],
  ['storiesStarted', 'Stories started'],
  ['storiesFinished', 'Stories finished'],
  ['fixSolved', 'Fix cases solved'],
  ['proveAnswered', 'Prove questions answered'],
  ['gibbsQuestions', 'Questions to Gibbs'],
  ['madeSense', 'Said it made sense'],
  ['notReally', 'Said not really'],
];

export interface WeekRow {
  key: keyof Totals;
  label: string;
  now: number;
  before: number;
  /** "3 more", "2 fewer", "same". */
  change: string;
}

export function changeWords(now: number, before: number): string {
  if (now === before) return 'same';
  return now > before ? `${now - before} more` : `${before - now} fewer`;
}

export const weekRows = (now: Totals, before: Totals): WeekRow[] =>
  WEEK_ROWS.map(([key, label]) => ({ key, label, now: now[key], before: before[key], change: changeWords(now[key], before[key]) }));

const peopleWord = (n: number) => (n === 1 ? '1 person' : `${n.toLocaleString('en-US')} people`);

/** One sentence that answers "is anybody using it?". */
export function peopleSentence(t: Pick<Totals, 'people' | 'cameBack'>, when: string): string {
  if (t.people === 0) return `Nobody has come ${when} yet.`;
  const back = t.people === t.cameBack ? (t.people === 1 ? 'They had been here before.' : 'All of them had been here before.') : t.cameBack === 0 ? 'Nobody had been here before.' : `${t.cameBack.toLocaleString('en-US')} had been here before.`;
  return `${peopleWord(t.people)} came ${when}. ${back}`;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Tue 29 Dec". */
export const dayWords = (day: string) => `${DAY_NAMES[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${weekLabel(day)}`;

export const weekName = (s: Span) => `${weekLabel(s.from)} to ${weekLabel(addDays(s.to, -1))}`;

// ── Feedback, in words ──────────────────────────────────────────────────────────────────────────

export interface FeedbackItem {
  id: string;
  kind: 'moment' | 'form';
  at: string;
  /** "Pump", "The plant", or the tag of the page the form was on. */
  where: string;
  after: 'story' | 'fix' | null;
  answer: 'yes' | 'no' | null;
  rating: number | null;
  message: string | null;
  contact: string | null;
  device: string | null;
  /** The owner's own test: shown, never counted. */
  mine: boolean;
}

export function feedbackTitle(f: Pick<FeedbackItem, 'where' | 'after' | 'answer' | 'rating'>): string {
  const after = f.after === 'story' ? ', after the story' : f.after === 'fix' ? ', after a Fix case' : '';
  const head = f.answer === 'no' ? 'Not really' : f.answer === 'yes' ? 'Made sense' : f.rating ? `${f.rating} out of 5` : 'Message';
  return `${head} · ${f.where}${after}`;
}
