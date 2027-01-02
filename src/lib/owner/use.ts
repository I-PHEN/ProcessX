/**
 * Who uses what, for the owner's page: the features, a row of days for each person, and a day in
 * words. No database, no browser. Checked by scripts/validate-feedback.ts.
 */
import type { EventName } from '@/lib/analytics/events';
import { isLabId, LAB_NAMES, type Device, type LabId } from '@/lib/feedback/rules';

interface FeatureDef {
  id: string;
  name: string;
  /** What is counted. Opening a page or starting something is not using it. */
  event: EventName;
}

/** In the order the page lists them, and the order a day is told in. */
export const FEATURES = [
  { id: 'story', name: 'Stories', event: 'walkthrough_complete' },
  { id: 'control', name: 'Moving a control', event: 'control_moved' },
  { id: 'part', name: 'Opening a part', event: 'part_opened' },
  { id: 'fix', name: 'Fix', event: 'fix_solved' },
  { id: 'prove', name: 'Prove', event: 'prove_answered' },
  { id: 'gibbs', name: 'Gibbs', event: 'ask_gibbs' },
  { id: 'predict', name: 'Daily Predict', event: 'predict_complete' },
  { id: 'shift', name: 'Shift of the Day', event: 'shift_finished' },
  { id: 'evening', name: 'Keep the lights on', event: 'evening_finished' },
] as const satisfies readonly FeatureDef[];
export type FeatureId = (typeof FEATURES)[number]['id'];

/** One person, one day, one kind of event in one lab, as the database counts it. */
export interface UseRow {
  no: number;
  firstDay: string;
  day: string;
  name: string;
  lab: string | null;
  n: number;
  /** How far into a story they got, and how long it is. */
  step: number | null;
  of: number | null;
}

export interface Did {
  /** A feature they used; a story they left; or a lab they only opened. */
  what: FeatureId | 'left' | 'opened';
  lab: LabId | null;
  n: number;
  step?: number;
  of?: number;
}
export interface PersonDay {
  day: string;
  did: Did[];
}
export interface Person {
  /** Their place in the order people first came. It never changes, and says nothing about who they are. */
  no: number;
  firstDay: string;
  devices: Device[];
  days: PersonDay[];
}
export interface FeatureCount {
  id: FeatureId;
  people: number;
  /** Of those, the ones who used it on more than one day. */
  again: number;
}
export interface OwnerUse {
  from: string;
  today: string;
  /** Everybody who came in these days; `people` is the newest of them. */
  came: number;
  /** The ones who used any feature at all. */
  any: Omit<FeatureCount, 'id'>;
  features: FeatureCount[];
  people: Person[];
  earlier: number;
}

export const USE_DAYS = 28;
export const PEOPLE_SENT = 200;

/** Did they use this feature that day, or any feature at all? */
export const usedFeature = (d: PersonDay, feature: FeatureId | null): boolean =>
  d.did.some((x) => (feature === null ? x.what !== 'left' && x.what !== 'opened' : x.what === feature));

function didOn(rows: readonly UseRow[]): Did[] {
  const did: Did[] = [];
  const labOf = (r: UseRow) => (isLabId(r.lab) ? r.lab : null);
  for (const f of FEATURES) {
    for (const r of rows) if (r.name === f.event) did.push({ what: f.id, lab: labOf(r), n: r.n });
    if (f.id !== 'story') continue;
    // A story with a beginning and no end, told where it stopped.
    const finished = new Set(rows.filter((r) => r.name === 'walkthrough_complete').map(labOf));
    const begun = new Map<LabId | null, UseRow>();
    for (const r of rows) {
      if (r.name !== 'walkthrough_start' && r.name !== 'story_step') continue;
      if (!finished.has(labOf(r)) && !(begun.get(labOf(r))?.step)) begun.set(labOf(r), r);
    }
    for (const [lab, r] of begun) did.push({ what: 'left', lab, n: 1, ...(r.step && r.of ? { step: r.step, of: r.of } : {}) });
  }
  for (const r of rows) if (r.name === 'lab_opened' && labOf(r)) did.push({ what: 'opened', lab: labOf(r), n: r.n });
  return did;
}

export function peopleAndFeatures(rows: readonly UseRow[], devices: ReadonlyMap<number, Device[]>, span: { from: string; today: string }): OwnerUse {
  const byPerson = new Map<number, { firstDay: string; days: Map<string, UseRow[]> }>();
  for (const r of rows) {
    const p = byPerson.get(r.no) ?? { firstDay: r.firstDay, days: new Map<string, UseRow[]>() };
    byPerson.set(r.no, p);
    p.days.set(r.day, [...(p.days.get(r.day) ?? []), r]);
  }
  const everybody: Person[] = [...byPerson]
    .sort(([a], [b]) => a - b)
    .map(([no, p]) => ({
      no,
      firstDay: p.firstDay,
      devices: devices.get(no) ?? [],
      days: [...p.days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, of]) => ({ day, did: didOn(of) })),
    }));
  const count = (feature: FeatureId | null) => {
    const daysEach = everybody.map((p) => p.days.filter((d) => usedFeature(d, feature)).length);
    return { people: daysEach.filter((n) => n > 0).length, again: daysEach.filter((n) => n > 1).length };
  };
  const features = FEATURES.map(({ id }) => ({ id, ...count(id) }));
  const people = everybody.slice(-PEOPLE_SENT);
  return { ...span, came: everybody.length, any: count(null), features, people, earlier: everybody.length - people.length };
}

// ── In words ────────────────────────────────────────────────────────────────────────────────────

const andList = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** "the pump", "the power station". */
const labWords = (lab: LabId) => `the ${LAB_NAMES[lab].replace(/^The /, '').toLowerCase()}`;

function didWords({ what, lab, n, step, of }: Did): string {
  const at = (word: string) => (lab ? ` ${word} ${labWords(lab)}` : '');
  const some = (one: string, many: string) => (n === 1 ? one : `${n.toLocaleString('en-US')} ${many}`);
  switch (what) {
    case 'story':
      return `finished ${lab ? 'the' : 'a'} story${at('of')}`;
    case 'left':
      return step && of ? `left ${lab ? 'the' : 'a'} story${at('of')} at step ${step} of ${of}` : `started ${lab ? 'the' : 'a'} story${at('of')} and did not finish it`;
    case 'control':
      return `moved a control${at('on')}`;
    case 'part':
      return `opened ${some('a part', 'parts')}${at('of')}`;
    case 'fix':
      return `solved ${some('a Fix case', 'Fix cases')}${at('on')}`;
    case 'prove':
      return `answered ${some('a Prove question', 'Prove questions')}${at('on')}`;
    case 'gibbs':
      return `asked Gibbs ${some('a question', 'questions')}${at('about')}`;
    case 'predict':
      return 'played Daily Predict';
    case 'shift':
      return 'finished the Shift of the Day';
    case 'evening':
      return 'ran the evening at the power station';
    case 'opened':
      return `looked at ${labWords(lab!)}`;
  }
}

/** One day as a sentence. What they opened is only worth telling when they did nothing else. */
export function dayStory(d: PersonDay): string {
  const did = d.did.filter((x) => x.what !== 'opened');
  const opened = d.did.flatMap((x) => (x.what === 'opened' && x.lab ? [labWords(x.lab)] : []));
  const words = did.length > 0 ? did.map(didWords).join(', ') : opened.length > 0 ? `looked at ${andList(opened)}, and used nothing` : 'opened the app and used nothing';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

export const personName = (p: Pick<Person, 'no' | 'devices'>): string => `Person ${p.no}${p.devices.length > 0 ? `, ${andList(p.devices)}` : ''}`;

/** How long they have been away, once it is worth saying. */
export function endWords(p: Pick<Person, 'firstDay' | 'days'>, today: string): string | null {
  const last = p.days.at(-1)!.day;
  const away = Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000);
  if (away < 1) return null;
  if (last === p.firstDay) return 'Has not come back.';
  return away < 7 ? null : `Last here ${away} days ago.`;
}
