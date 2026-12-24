/**
 * What a case costs. Pure, so a validator can prove that the expert's route is right and that no
 * student can beat it. The rules:
 * - reading a part takes ten minutes; opening the machine takes three hours; a hint takes an hour;
 * - changing a part that was fine costs its repair and its downtime, from the machine block;
 * - naming the culprit before the others are cleared sends the crew to clear them, at half as much again.
 * Nothing runs on a clock.
 */
import type { PartNotes } from '@/lib/arena/partNotes';
import type { FixCase, FixSet, FixSuspect } from './types';

export const LOOK_HOURS = 1 / 6;
export const OPEN_HOURS = 3;
export const HINT_HOURS = 1;
/** Changing any part takes at least this, whatever the block says. */
export const SWAP_HOURS = 4;
export const SWAP_USD = 1000;
export const CREW_FACTOR = 1.5;

export interface Spent {
  /** Parts read, in order. */
  checks: readonly string[];
  /** Parts a hint pointed at. */
  hints: readonly string[];
  /** Innocent suspects whose part was changed. */
  wrong: readonly string[];
  named: boolean;
}
export const NOTHING_SPENT: Spent = { checks: [], hints: [], wrong: [], named: false };

export interface Lab<I, R> {
  set: FixSet<I, R>;
  baseline: I;
  solve: (i: I) => R;
  notes: PartNotes<R>;
  /** Parts on the machine that can be tapped. */
  partIds: readonly string[];
}

const round = (usd: number) => Math.round(usd / 10) * 10;

const hours = new WeakMap<object, number>();
export function hourUsd<I, R>(lab: Lab<I, R>): number {
  const known = hours.get(lab);
  if (known !== undefined) return known;
  const { tonnes, usdPerTonne } = lab.set.hour;
  const usd = round(tonnes(lab.solve(lab.baseline)) * usdPerTonne);
  hours.set(lab, usd);
  return usd;
}

const checkHours = <I, R>(lab: Lab<I, R>, partId: string) => (lab.set.inside.includes(partId) ? OPEN_HOURS : LOOK_HOURS);

export const checkUsd = <I, R>(lab: Lab<I, R>, partId: string) => round(checkHours(lab, partId) * hourUsd(lab));
export const hintUsd = <I, R>(lab: Lab<I, R>) => round(HINT_HOURS * hourUsd(lab));

export const seenOf = <I, R>(lab: Lab<I, R>, c: FixCase<I, R>): R => lab.solve({ ...lab.baseline, ...c.fault });

/** Repair and downtime for changing this suspect's part, with nothing wrong with it. */
export function wrongFix<I, R>(lab: Lab<I, R>, s: FixSuspect<I, R>): { repairUsd: number; hours: number; usd: number } {
  const bill = s.wouldBe ? lab.set.failures(lab.solve({ ...lab.baseline, ...s.wouldBe })) : null;
  const repairUsd = Math.max(SWAP_USD, bill?.totalRepairUsd ?? 0);
  const hours = Math.max(SWAP_HOURS, bill?.totalDowntimeHrs ?? 0);
  return { repairUsd, hours, usd: round(repairUsd + hours * hourUsd(lab)) };
}

const amount = (text: string) => {
  const m = /-?[\d,]*\.?\d+/.exec(text);
  return m ? Number(m[0].replace(/,/g, '')) : null;
};

/** How a reading stands against a good day. A person can reason with this; nobody can with the size of it. */
export type Way = 'same' | 'higher' | 'lower' | 'different';

export function wayOf(now: string, goodDay: string): Way {
  if (now === goodDay) return 'same';
  const [x, y] = [amount(now), amount(goodDay)];
  if (x === null || y === null) return 'different';
  if (Math.abs(x - y) <= 0.08 * Math.max(Math.abs(x), Math.abs(y))) return 'same';
  return x > y ? 'higher' : 'lower';
}

/** The same few solves are asked for on every tap, so each answer is kept with its lab. */
const cleared = new WeakMap<object, Map<string, string[]>>();

/**
 * Parts whose reading clears this innocent suspect: had they done it, the part would have moved another
 * way from a good day than it has.
 */
export function clearingParts<I, R>(lab: Lab<I, R>, c: FixCase<I, R>, s: FixSuspect<I, R>): string[] {
  if (s.clearedBy) return [...s.clearedBy.partIds];
  if (!s.wouldBe) return [];
  const known = cleared.get(lab) ?? new Map<string, string[]>();
  cleared.set(lab, known);
  const key = `${c.id}/${s.id}`;
  const before = known.get(key);
  if (before) return before;
  const seen = seenOf(lab, c);
  const well = lab.solve(lab.baseline);
  const guilty = lab.solve({ ...lab.baseline, ...s.wouldBe });
  const parts = lab.partIds.filter((id) => {
    const [now, then, good] = [seen, guilty, well].map((x) => lab.notes.card(id, x)?.reading.value);
    return now !== undefined && then !== undefined && good !== undefined && wayOf(now, good) !== wayOf(then, good);
  });
  known.set(key, parts);
  return parts;
}

export const innocents = <I, R>(c: FixCase<I, R>) => c.suspects.filter((s) => s.id !== c.culprit);

/** Frames and feet: they can be read, but nobody would walk up to them first. */
const LAST_RESORT = new Set(['skirt', 'saddles', 'platform', 'bolts', 'baseplate', 'manway', 'vent']);
/** Between parts of the same price, one with something to notice comes first. */
const appeal = <I, R>(c: FixCase<I, R>, parts: readonly string[]) => parts.reduce((n, p) => n + (c.finds?.[p] ? 1 : 0) - (LAST_RESORT.has(p) ? 2 : 0), 0) / Math.max(1, parts.length);

/** The cheapest parts to read that clear every suspect still open, or null if nothing does. */
export function cheapestProof<I, R>(lab: Lab<I, R>, c: FixCase<I, R>, done: Pick<Spent, 'checks' | 'wrong'> = NOTHING_SPENT): string[] | null {
  const open = innocents(c)
    .filter((s) => !done.wrong.includes(s.id))
    .map((s) => clearingParts(lab, c, s))
    .filter((parts) => !parts.some((p) => done.checks.includes(p)));
  let best: { parts: string[]; hours: number } | null = null;
  // At most two suspects are innocent, so at most two parts are ever needed.
  const walk = (i: number, parts: string[]) => {
    if (i === open.length) {
      const hours = parts.reduce((h, p) => h + checkHours(lab, p), 0);
      const better = !best || hours < best.hours - 1e-9 || (hours < best.hours + 1e-9 && appeal(c, parts) > appeal(c, best.parts));
      if (better) best = { parts, hours };
      return;
    }
    if (open[i].some((p) => parts.includes(p))) return walk(i + 1, parts);
    for (const p of open[i]) walk(i + 1, [...parts, p]);
  };
  walk(0, []);
  return (best as { parts: string[] } | null)?.parts ?? null;
}

export interface Bill {
  checksUsd: number;
  hintsUsd: number;
  wrongUsd: number;
  /** What the crew spent clearing suspects the student had not. */
  crewUsd: number;
  /** Parts the crew read. */
  crewChecks: string[];
  totalUsd: number;
}

export function bill<I, R>(lab: Lab<I, R>, c: FixCase<I, R>, spent: Spent): Bill {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const checksUsd = sum(spent.checks.map((p) => checkUsd(lab, p)));
  const hintsUsd = spent.hints.length * hintUsd(lab);
  const wrongUsd = sum(spent.wrong.map((id) => wrongFix(lab, c.suspects.find((s) => s.id === id)!).usd));
  const crewChecks = spent.named ? (cheapestProof(lab, c, spent) ?? []) : [];
  const crewUsd = round(CREW_FACTOR * sum(crewChecks.map((p) => checkUsd(lab, p))));
  return { checksUsd, hintsUsd, wrongUsd, crewUsd, crewChecks, totalUsd: checksUsd + hintsUsd + wrongUsd + crewUsd };
}

/** What someone who knows this machine would spend: just enough to be sure. */
export function expert<I, R>(lab: Lab<I, R>, c: FixCase<I, R>): { parts: string[]; usd: number } {
  const parts = cheapestProof(lab, c) ?? [];
  return { parts, usd: bill(lab, c, { ...NOTHING_SPENT, checks: parts, named: true }).totalUsd };
}

/** The next part a hint points at: one the expert would still read. Null when nothing is left to clear. */
export const nextHint = <I, R>(lab: Lab<I, R>, c: FixCase<I, R>, spent: Spent): string | null =>
  cheapestProof(lab, c, spent)?.find((p) => !spent.hints.includes(p)) ?? null;

/** What a check tells you: the reading, and the same reading on a good day. */
export function reading<I, R>(lab: Lab<I, R>, c: FixCase<I, R>, partId: string): { name: string; label: string; now: string; well: string; way: Way } | null {
  const now = lab.notes.card(partId, seenOf(lab, c));
  const well = lab.notes.card(partId, lab.solve(lab.baseline));
  if (!now || !well) return null;
  return { name: now.name, label: now.reading.label, now: now.reading.value, well: well.reading.value, way: wayOf(now.reading.value, well.reading.value) };
}

/** Why a part clears a suspect: which way it went, and which way it would have gone. Null when it does not. */
export function clears<I, R>(lab: Lab<I, R>, c: FixCase<I, R>, s: FixSuspect<I, R>, partId: string): { way: Way; wouldBe: Way | null } | null {
  if (!clearingParts(lab, c, s).includes(partId)) return null;
  const good = lab.notes.card(partId, lab.solve(lab.baseline))!.reading.value;
  const now = lab.notes.card(partId, seenOf(lab, c))!.reading.value;
  if (s.clearedBy || !s.wouldBe) return { way: wayOf(now, good), wouldBe: null };
  return { way: wayOf(now, good), wouldBe: wayOf(lab.notes.card(partId, lab.solve({ ...lab.baseline, ...s.wouldBe }))!.reading.value, good) };
}

export const usd = (v: number) => `$${v.toLocaleString('en-US')}`;
